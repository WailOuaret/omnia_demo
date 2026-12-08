#!/usr/bin/env python3
"""Smoke-test labeled Argentina–Belgium prompt against local Ollama mistral."""
from __future__ import annotations

import json
import urllib.request

PROMPT = """1. Use the following pieces of context to determine if the final triple present correct fact or not.
2. Is the triple correct: answer "1" if it is correct and "0" otherwise.
3. If you don't know the answer, just say that "-1"
4. Start the answer with 'Score:'
5. A triple represent a relation between the head entity and the tail entity
6. After the score, add one short sentence of justification.
7. Entity and relation names below are verified dataset labels. Do not invent alternate meanings for identifiers.

Here similar triples to help you make a decision:
Context:
Head:United Kingdom\t Relation:diplomatic relation\t Tail:Belgium
Head:Kingdom of the Netherlands\t Relation:diplomatic relation\t Tail:Belgium
Here the triple to evaluate:
Triple: Head:Argentina\t Relation:diplomatic relation\t Tail:Belgium

Helpful Answer:"""


def main() -> None:
    body = json.dumps(
        {"model": "mistral:latest", "prompt": PROMPT, "stream": False, "options": {"temperature": 0.1}}
    ).encode()
    req = urllib.request.Request(
        "http://127.0.0.1:11434/api/generate",
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=180) as resp:
        data = json.loads(resp.read().decode())
    raw = data.get("response", "")
    print(raw)
    bad = any(x in raw.lower() for x in ("antarctica", "continent", "has primary continent"))
    print("---")
    print("BAD_WIKIDATA_HALLUCINATION" if bad else "NO_CONTINENT_HALLUCINATION")


if __name__ == "__main__":
    main()
