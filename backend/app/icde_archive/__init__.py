"""OMNIA+ICDE V3 archive-only presentation service.

Serves recorded HPC results only: indexed reads of the imported campaign outputs, recorded validation
tracks and recorded adaptation runs, plus session-local review. It never imports the research code,
torch, an LLM client or the V2 live layer (backend.app.icde.router / generation / semantic / adaptation).
"""
