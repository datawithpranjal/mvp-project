import hashlib

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Response

from app.api.routes.auth import auth_service, current_profile

router = APIRouter(tags=["research"])
STUDY_SHA256 = "ad12041dd6eb906b826e98604a47317fedb48e8b2a6e83228f28418216b9df64"


def _study_bytes() -> bytes:
    if not auth_service.postgres_url:
        raise HTTPException(503, "Study temporarily unavailable.")
    try:
        with psycopg.connect(auth_service.postgres_url, connect_timeout=5) as connection:
            row = connection.execute(
                "SELECT content FROM tdf_research.files WHERE sha256 = %s",
                (STUDY_SHA256,),
            ).fetchone()
    except psycopg.Error:
        raise HTTPException(503, "Study temporarily unavailable.") from None
    if not row or hashlib.sha256(row[0]).hexdigest() != STUDY_SHA256:
        raise HTTPException(503, "Study temporarily unavailable.")
    return row[0]


@router.get("/api/v1/research/2027.csv", dependencies=[Depends(current_profile)], response_class=Response)
def download_study() -> Response:
    """Viewer edition only. Requires a valid free or Premium session."""
    return Response(
        content=_study_bytes(),
        media_type="text/csv",
        headers={
            "Content-Disposition": 'attachment; filename="India-DE-1000-Job-Descriptions-2026.csv"',
            "Cache-Control": "private, no-store",
            "X-Robots-Tag": "noindex",
        },
    )
