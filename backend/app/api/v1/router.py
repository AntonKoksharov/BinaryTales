from fastapi import APIRouter
from app.api.v1 import auth, transactions, categories, goals, analytics, notifications, achievements, imports

from app.api.v1 import articles

api_v1_router = APIRouter()

api_v1_router.include_router(articles.router)
api_v1_router.include_router(auth.router)
api_v1_router.include_router(transactions.router)
api_v1_router.include_router(categories.router)
api_v1_router.include_router(goals.router)
api_v1_router.include_router(analytics.router)
api_v1_router.include_router(notifications.router)
api_v1_router.include_router(achievements.router)
api_v1_router.include_router(imports.router)
