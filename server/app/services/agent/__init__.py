"""Post Creator agent: ReAct-style tool-using loop over existing generation services.

This package is additive. Legacy single-shot planning at
``services.post_creator.create_post_plan`` keeps working; the agent lives
alongside it and is wired into new endpoints under
``/api/post-creator/chat/sessions/{id}/run`` + ``/runs/*``.
"""

from __future__ import annotations
