from __future__ import annotations

from fastapi import FastAPI

from app.main.api.router import api_router, root_router
from app.main.config.settings import get_settings
from app.main.core.lifespan import lifespan
from app.main.core.logging import configure_logging
from app.main.middleware.cors import install_cors
from app.main.middleware.request_id import install_request_id


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging(settings.log_level)

    app = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        lifespan=lifespan,
    )

    install_request_id(app)
    install_cors(app, settings.allow_origins)

    app.include_router(root_router)
    app.include_router(api_router, prefix=settings.api_prefix)

    return app
