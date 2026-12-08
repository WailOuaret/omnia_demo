#!/bin/bash
#SBATCH --job-name=omnia-rag-v1
#SBATCH --account=a100
#SBATCH --qos=a100_qos
#SBATCH --partition=gpu-A100
#SBATCH --gres=gpu:A100_80GB:1
#SBATCH --cpus-per-task=8
#SBATCH --mem=32G
#SBATCH --time=04:00:00
#SBATCH --output=%x_%j.out
# Usage: sbatch run_rag.sbatch <campaign_dir> [datasets]
set -u
CAMP="$1"; DS="${2:-WD-singer,NELL23K}"
PORT=$((11500 + SLURM_JOB_ID % 400))
export OLLAMA_MODELS="$HOME/ollama/models" OLLAMA_HOST="127.0.0.1:${PORT}" OLLAMA_NUM_PARALLEL=8 OLLAMA_KEEP_ALIVE=-1
LOG="$CAMP/hpc_logs"; mkdir -p "$LOG"
{ date -Is; hostname; nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv; "$HOME/ollama/bin/ollama" --version; } > "$LOG/env_${SLURM_JOB_ID}.txt" 2>&1
"$HOME/ollama/bin/ollama" serve > "$LOG/ollama_${SLURM_JOB_ID}.log" 2>&1 &
OPID=$!
for i in $(seq 1 60); do curl -sf "http://127.0.0.1:${PORT}/api/tags" > "$LOG/tags_${SLURM_JOB_ID}.json" && break; sleep 2; done
( while kill -0 $OPID 2>/dev/null; do nvidia-smi --query-gpu=utilization.gpu,memory.used --format=csv,noheader >> "$LOG/gpu_${SLURM_JOB_ID}.csv"; sleep 30; done ) &
python3 "$SLURM_SUBMIT_DIR/rag_worker.py" --camp "$CAMP" --datasets "$DS" --host "http://127.0.0.1:${PORT}" --workers 8
RC=$?
kill $OPID; wait $OPID 2>/dev/null
date -Is >> "$LOG/env_${SLURM_JOB_ID}.txt"
exit $RC
