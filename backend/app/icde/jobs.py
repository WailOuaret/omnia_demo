"""Bounded in-process job runner for live computations (one job at a time, cancellable)."""
from __future__ import annotations

import hashlib
import json
import threading
import time
import traceback
import uuid
from collections import OrderedDict
from typing import Any, Callable, Dict, List, Optional

from . import config

STATES = ("queued", "running", "succeeded", "failed", "canceled", "unavailable")


class Job:
    def __init__(self, kind: str, params: Dict[str, Any], fn: Callable[["Job"], Dict[str, Any]], dedupe_key: str):
        self.id = uuid.uuid4().hex[:12]
        self.kind = kind
        self.params = params
        self.fn = fn
        self.dedupe_key = dedupe_key
        self.state = "queued"
        self.created = time.time()
        self.started: Optional[float] = None
        self.finished: Optional[float] = None
        self.stages: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()
        self.result: Optional[Dict[str, Any]] = None
        self.error: Optional[str] = None
        self._cancel = threading.Event()

    # called from worker code
    def progress(self, stage: str, info: Dict[str, Any]) -> None:
        cur = self.stages.get(stage, {})
        cur.update(info)
        cur["updated"] = time.time()
        self.stages[stage] = cur

    def cancelled(self) -> bool:
        if self._cancel.is_set():
            return True
        if self.started and time.time() - self.started > config.LIVE_JOB_TIMEOUT_S:
            self.error = f"timeout after {config.LIVE_JOB_TIMEOUT_S}s"
            return True
        return False

    def summary(self, with_result: bool = True) -> Dict[str, Any]:
        d = {
            "id": self.id,
            "kind": self.kind,
            "state": self.state,
            "params": self.params,
            "created": self.created,
            "started": self.started,
            "finished": self.finished,
            "elapsed_s": round(((self.finished or time.time()) - (self.started or self.created)), 3),
            "stages": self.stages,
            "error": self.error,
        }
        if with_result:
            d["result"] = self.result
        return d


class JobManager:
    def __init__(self) -> None:
        self._jobs: "OrderedDict[str, Job]" = OrderedDict()
        self._queue: List[Job] = []
        self._lock = threading.Lock()
        self._cv = threading.Condition(self._lock)
        self._worker = threading.Thread(target=self._loop, name="icde-jobs", daemon=True)
        self._worker.start()

    @staticmethod
    def key(kind: str, params: Dict[str, Any]) -> str:
        return hashlib.sha256(json.dumps([kind, params], sort_keys=True, default=str).encode()).hexdigest()[:20]

    def submit(self, kind: str, params: Dict[str, Any], fn: Callable[[Job], Dict[str, Any]], dedupe: bool = True) -> Job:
        k = self.key(kind, params)
        with self._lock:
            if dedupe:
                for j in reversed(self._jobs.values()):
                    if j.dedupe_key == k and j.state in ("queued", "running", "succeeded"):
                        return j
            job = Job(kind, params, fn, k)
            self._jobs[job.id] = job
            while len(self._jobs) > 200:
                self._jobs.popitem(last=False)
            self._queue.append(job)
            self._cv.notify()
            return job

    def get(self, jid: str) -> Optional[Job]:
        return self._jobs.get(jid)

    def list(self) -> List[Dict[str, Any]]:
        return [j.summary(with_result=False) for j in reversed(self._jobs.values())]

    def cancel(self, jid: str) -> Optional[Job]:
        j = self._jobs.get(jid)
        if j is None:
            return None
        with self._lock:
            if j.state == "queued":
                j.state = "canceled"
                j.finished = time.time()
                if j in self._queue:
                    self._queue.remove(j)
            elif j.state == "running":
                j._cancel.set()
        return j

    def _loop(self) -> None:
        while True:
            with self._lock:
                while not self._queue:
                    self._cv.wait()
                job = self._queue.pop(0)
                if job.state != "queued":
                    continue
                job.state = "running"
                job.started = time.time()
            try:
                res = job.fn(job)
                if job._cancel.is_set() or (job.error and job.error.startswith("timeout")):
                    job.state = "canceled"
                elif isinstance(res, dict) and res.get("status") == "UNAVAILABLE":
                    job.state = "unavailable"
                    job.result = res
                else:
                    job.state = "succeeded"
                    job.result = res
            except Exception as exc:  # noqa: BLE001
                from .generation import Cancelled

                if isinstance(exc, Cancelled):
                    job.state = "canceled"
                else:
                    job.state = "failed"
                    job.error = f"{type(exc).__name__}: {exc}"
                    job.result = {"trace": traceback.format_exc()[-4000:]}
            finally:
                job.finished = time.time()


_MANAGER: Optional[JobManager] = None
_MLOCK = threading.Lock()


def manager() -> JobManager:
    global _MANAGER
    with _MLOCK:
        if _MANAGER is None:
            _MANAGER = JobManager()
        return _MANAGER
