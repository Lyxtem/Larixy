# SPDX-License-Identifier: Apache-2.0
"""The presigned attachment upload flow. Mirrors ``rest/uploads.ts``:
plan the upload, PUT the parts to presigned URLs, complete, and reference
the uploaded files from the message send."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Optional

from ..types import Snowflake
from .transport import RestTransport


@dataclass
class FileInput:
    """An in-memory file to attach to a message."""

    name: str
    data: bytes
    content_type: Optional[str] = None
    title: Optional[str] = None
    description: Optional[str] = None


class AttachmentUploader:
    def __init__(self, transport: RestTransport) -> None:
        self._transport = transport

    async def upload(
        self, channel_id: Snowflake, files: list[FileInput]
    ) -> list[dict[str, Any]]:
        """Upload files and return the attachment references for a send."""
        prepared = [
            (
                file,
                index,
                file.data,
                file.content_type or "application/octet-stream",
            )
            for index, file in enumerate(files)
        ]
        plan = await self._transport.request(
            "POST",
            f"/channels/{channel_id}/attachments",
            json={
                "attachments": [
                    {
                        "id": index,
                        "filename": file.name,
                        "file_size": len(data),
                        "content_type": content_type,
                    }
                    for file, index, data, content_type in prepared
                ]
            },
        )

        completions: list[dict[str, Any]] = []
        references: list[dict[str, Any]] = []
        for item in plan.get("attachments", []):
            source = next((p for p in prepared if p[1] == item.get("id")), None)
            if source is None:
                raise ValueError(f"Upload plan returned an unknown attachment id {item.get('id')}")
            file, _index, data, content_type = source
            if item.get("upload_mode") == "singlepart":
                await self._put(item["upload_url"], data, content_type)
            else:
                parts = sorted(item.get("parts", []), key=lambda p: p["part_number"])
                part_size = int(item["part_size"])
                for part in parts:
                    start = (int(part["part_number"]) - 1) * part_size
                    chunk = data[start : start + part_size]
                    await self._put(part["upload_url"], chunk, content_type)
                completions.append(
                    {
                        "upload_filename": item["upload_filename"],
                        "upload_id": item["upload_id"],
                    }
                )
            references.append(
                {
                    "id": item["id"],
                    "filename": item["filename"],
                    "content_type": item["content_type"],
                    "file_size": item["file_size"],
                    "upload_filename": item["upload_filename"],
                    "title": file.title,
                    "description": file.description,
                }
            )

        if completions:
            await self._transport.request(
                "POST",
                f"/channels/{channel_id}/attachments/complete",
                json={"uploads": completions},
            )
        return references

    async def _put(self, url: str, data: bytes, content_type: str) -> None:
        response = await self._transport.fetch_raw(
            url, method="PUT", content=data, headers={"content-type": content_type}
        )
        if response.status_code >= 400:
            raise ValueError(f"Attachment upload failed: HTTP {response.status_code}")
