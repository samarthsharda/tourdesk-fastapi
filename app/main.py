from __future__ import annotations

import json
import secrets
import sqlite3
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field


BASE_DIR = Path(__file__).resolve().parent
ROOT_DIR = BASE_DIR.parent
DB_PATH = ROOT_DIR / "tourdesk.db"

app = FastAPI(title="TourDesk", version="1.0.0")
app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")


class OtpRequestPayload(BaseModel):
    method: str = Field(pattern="^(email|phone)$")
    identity: str = Field(min_length=3, max_length=120)


class LoginPayload(BaseModel):
    method: str = Field(pattern="^(email|phone|google)$")
    identity: str = Field(min_length=3, max_length=120)
    name: str = Field(min_length=2, max_length=80)
    otp: str | None = Field(default=None, min_length=6, max_length=6)


class JoinPayload(BaseModel):
    session_id: str
    role: str = Field(pattern="^(client|guide)$")
    group_id: str = Field(min_length=4, max_length=30)


class DocumentPayload(BaseModel):
    session_id: str
    title: str = Field(min_length=2, max_length=80)
    category: str = Field(min_length=2, max_length=40)
    reference: str = Field(min_length=2, max_length=120)
    travel_date: str = Field(min_length=4, max_length=40)


class MessagePayload(BaseModel):
    session_id: str
    body: str = Field(min_length=1, max_length=500)


class SupportPayload(BaseModel):
    session_id: str
    subject: str = Field(min_length=3, max_length=100)
    priority: str = Field(pattern="^(low|medium|high|urgent)$")
    description: str = Field(min_length=5, max_length=700)


def db() -> sqlite3.Connection:
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def row_to_dict(row: sqlite3.Row | None) -> dict[str, Any] | None:
    return dict(row) if row else None


def rows_to_list(rows: list[sqlite3.Row]) -> list[dict[str, Any]]:
    return [dict(row) for row in rows]


def init_db() -> None:
    with db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS groups (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                destination TEXT NOT NULL,
                company_contact TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                identity TEXT NOT NULL,
                login_method TEXT NOT NULL,
                role TEXT NOT NULL,
                group_id TEXT,
                phone TEXT NOT NULL DEFAULT '',
                avatar TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(group_id) REFERENCES groups(id)
            );

            CREATE TABLE IF NOT EXISTS documents (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                group_id TEXT NOT NULL,
                title TEXT NOT NULL,
                category TEXT NOT NULL,
                reference TEXT NOT NULL,
                travel_date TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(user_id) REFERENCES users(id),
                FOREIGN KEY(group_id) REFERENCES groups(id)
            );

            CREATE TABLE IF NOT EXISTS messages (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                group_id TEXT NOT NULL,
                body TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(user_id) REFERENCES users(id),
                FOREIGN KEY(group_id) REFERENCES groups(id)
            );

            CREATE TABLE IF NOT EXISTS support_tickets (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                group_id TEXT NOT NULL,
                subject TEXT NOT NULL,
                priority TEXT NOT NULL,
                description TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'Open',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(user_id) REFERENCES users(id),
                FOREIGN KEY(group_id) REFERENCES groups(id)
            );

            CREATE TABLE IF NOT EXISTS auth_otps (
                id TEXT PRIMARY KEY,
                method TEXT NOT NULL,
                identity TEXT NOT NULL,
                code TEXT NOT NULL,
                used INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            """
        )

        demo_user_ids = ("guide-demo", "client-1", "client-2", "client-3")
        demo_document_ids = ("doc-1", "doc-2", "doc-3")
        demo_message_ids = ("msg-1", "msg-2")
        conn.execute(
            f"DELETE FROM documents WHERE id IN ({','.join('?' for _ in demo_document_ids)})",
            demo_document_ids,
        )
        conn.execute(
            f"DELETE FROM messages WHERE id IN ({','.join('?' for _ in demo_message_ids)})",
            demo_message_ids,
        )
        conn.execute(
            f"DELETE FROM users WHERE id IN ({','.join('?' for _ in demo_user_ids)})",
            demo_user_ids,
        )
        conn.execute(
            "DELETE FROM groups WHERE id = ? AND NOT EXISTS (SELECT 1 FROM users WHERE group_id = ?)",
            ("INDIATOUR55", "INDIATOUR55"),
        )
        conn.commit()


@app.on_event("startup")
def on_startup() -> None:
    init_db()


@app.get("/")
def index() -> FileResponse:
    return FileResponse(BASE_DIR / "static" / "index.html")


@app.post("/api/auth/request-otp")
async def request_otp(payload: OtpRequestPayload) -> JSONResponse:
    code = f"{secrets.randbelow(900000) + 100000}"
    with db() as conn:
        conn.execute(
            "INSERT INTO auth_otps (id, method, identity, code) VALUES (?, ?, ?, ?)",
            (str(uuid4()), payload.method, payload.identity.strip().lower(), code),
        )
        conn.commit()

    return JSONResponse(
        {
            "message": "OTP generated for local testing.",
            "dev_otp": code,
        }
    )


@app.post("/api/login")
async def login(payload: LoginPayload) -> JSONResponse:
    if payload.method in {"email", "phone"}:
        with db() as conn:
            otp = conn.execute(
                """
                SELECT * FROM auth_otps
                WHERE method = ? AND identity = ? AND code = ? AND used = 0
                ORDER BY created_at DESC
                LIMIT 1
                """,
                (payload.method, payload.identity.strip().lower(), payload.otp or ""),
            ).fetchone()
            if not otp:
                raise HTTPException(status_code=401, detail="Invalid OTP")
            conn.execute("UPDATE auth_otps SET used = 1 WHERE id = ?", (otp["id"],))
            conn.commit()

    session_id = str(uuid4())
    return JSONResponse(
        {
            "session_id": session_id,
            "profile": {
                "name": payload.name,
                "identity": payload.identity,
                "method": payload.method,
            },
        }
    )


@app.post("/api/join")
async def join_group(payload: JoinPayload, request: Request) -> JSONResponse:
    profile = await request.json()
    profile_data = profile.get("profile", {})
    group_id = payload.group_id.strip().upper()

    with db() as conn:
        group = conn.execute("SELECT * FROM groups WHERE id = ?", (group_id,)).fetchone()
        if not group and payload.role == "guide":
            conn.execute(
                """
                INSERT INTO groups (id, name, destination, company_contact)
                VALUES (?, ?, ?, ?)
                """,
                (group_id, "New Tour Group", "Tour destination not set", "Company contact not set"),
            )
            group = conn.execute("SELECT * FROM groups WHERE id = ?", (group_id,)).fetchone()
        if not group:
            raise HTTPException(status_code=404, detail="Group ID not found. Ask your guide to create it first.")

        name = profile_data.get("name", "Tour Member")
        identity = profile_data.get("identity", "guest@tourdesk.local")
        method = profile_data.get("method", "email")
        avatar = "".join(part[:1] for part in name.split()[:2]).upper() or "TM"
        user_id = payload.session_id
        phone = identity if method == "phone" else ""

        conn.execute(
            """
            INSERT INTO users (id, name, identity, login_method, role, group_id, phone, avatar)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                identity = excluded.identity,
                login_method = excluded.login_method,
                role = excluded.role,
                group_id = excluded.group_id,
                phone = excluded.phone,
                avatar = excluded.avatar
            """,
            (user_id, name, identity, method, payload.role, group_id, phone, avatar),
        )
        conn.commit()

    return await state(payload.session_id)


@app.get("/api/state/{session_id}")
async def state(session_id: str) -> JSONResponse:
    with db() as conn:
        user = row_to_dict(conn.execute("SELECT * FROM users WHERE id = ?", (session_id,)).fetchone())
        if not user:
            raise HTTPException(status_code=404, detail="Session not joined to a group")

        group = row_to_dict(conn.execute("SELECT * FROM groups WHERE id = ?", (user["group_id"],)).fetchone())
        guide = row_to_dict(
            conn.execute(
                """
                SELECT id, name, identity, phone, avatar
                FROM users
                WHERE group_id = ? AND role = 'guide'
                ORDER BY created_at
                LIMIT 1
                """,
                (user["group_id"],),
            ).fetchone()
        )
        clients = rows_to_list(
            conn.execute(
                """
                SELECT id, name, identity, phone, avatar, created_at
                FROM users
                WHERE group_id = ? AND role = 'client'
                ORDER BY created_at
                """,
                (user["group_id"],),
            ).fetchall()
        )
        documents = rows_to_list(
            conn.execute(
                """
                SELECT documents.*, users.name AS owner_name
                FROM documents
                JOIN users ON users.id = documents.user_id
                WHERE documents.group_id = ?
                ORDER BY documents.created_at DESC
                """,
                (user["group_id"],),
            ).fetchall()
        )
        messages = rows_to_list(
            conn.execute(
                """
                SELECT messages.*, users.name AS sender_name, users.role AS sender_role, users.avatar
                FROM messages
                JOIN users ON users.id = messages.user_id
                WHERE messages.group_id = ?
                ORDER BY messages.created_at ASC
                """,
                (user["group_id"],),
            ).fetchall()
        )
        tickets = rows_to_list(
            conn.execute(
                """
                SELECT support_tickets.*, users.name AS owner_name
                FROM support_tickets
                JOIN users ON users.id = support_tickets.user_id
                WHERE support_tickets.group_id = ?
                ORDER BY support_tickets.created_at DESC
                """,
                (user["group_id"],),
            ).fetchall()
        )

    itinerary = [
        {"time": "07:30", "title": "Hotel lobby meetup", "place": "Add city"},
        {"time": "09:00", "title": "Morning activity", "place": "Add place"},
        {"time": "14:15", "title": "Transfer / travel", "place": "Add route"},
        {"time": "19:30", "title": "Check-in / dinner", "place": "Add hotel"},
    ]
    emergency = [
        {"label": "Company Operations", "value": group["company_contact"] if group else ""},
        {"label": "Local Coordinator", "value": "Not added"},
        {"label": "Emergency Desk", "value": "Not added"},
    ]

    return JSONResponse(
        {
            "user": user,
            "group": group,
            "guide": guide,
            "clients": clients,
            "documents": documents,
            "messages": messages,
            "tickets": tickets,
            "itinerary": itinerary,
            "emergency": emergency,
        }
    )


@app.post("/api/documents")
async def add_document(payload: DocumentPayload) -> JSONResponse:
    with db() as conn:
        user = conn.execute("SELECT * FROM users WHERE id = ?", (payload.session_id,)).fetchone()
        if not user:
            raise HTTPException(status_code=404, detail="Session not joined to a group")

        conn.execute(
            """
            INSERT INTO documents (id, user_id, group_id, title, category, reference, travel_date)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (str(uuid4()), user["id"], user["group_id"], payload.title, payload.category, payload.reference, payload.travel_date),
        )
        conn.commit()

    return await state(payload.session_id)


@app.post("/api/messages")
async def add_message(payload: MessagePayload) -> JSONResponse:
    with db() as conn:
        user = conn.execute("SELECT * FROM users WHERE id = ?", (payload.session_id,)).fetchone()
        if not user:
            raise HTTPException(status_code=404, detail="Session not joined to a group")

        conn.execute(
            "INSERT INTO messages (id, user_id, group_id, body) VALUES (?, ?, ?, ?)",
            (str(uuid4()), user["id"], user["group_id"], payload.body),
        )
        conn.commit()

    return await state(payload.session_id)


@app.post("/api/support")
async def add_support_ticket(payload: SupportPayload) -> JSONResponse:
    with db() as conn:
        user = conn.execute("SELECT * FROM users WHERE id = ?", (payload.session_id,)).fetchone()
        if not user:
            raise HTTPException(status_code=404, detail="Session not joined to a group")

        conn.execute(
            """
            INSERT INTO support_tickets (id, user_id, group_id, subject, priority, description)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (str(uuid4()), user["id"], user["group_id"], payload.subject, payload.priority, payload.description),
        )
        conn.commit()

    return await state(payload.session_id)


@app.get("/api/export/{session_id}")
async def export_group(session_id: str) -> JSONResponse:
    response = await state(session_id)
    return JSONResponse({"filename": "tourdesk-group-export.json", "data": json.loads(response.body)})
