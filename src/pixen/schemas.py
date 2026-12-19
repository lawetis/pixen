import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

VERSION = "0.1"
OCR = "rapidocr-onnxruntime:1.4.4/PP-OCRv4:cpu"
BBox = tuple[int, int, int, int]


class Error(Exception):
    def __init__(self, code: str, message: str):
        self.data = {
            "code": code,
            "message": message,
            "retryable": code
            in {"TIMEOUT", "BUSY", "MODEL_UNAVAILABLE", "IMAGE_EXPIRED"},
        }
        super().__init__(message)


class Config(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enhanced: bool = False
    endpoint: str = "http://127.0.0.1:11434"
    model: str = Field(default="qwen3-vl:4b", pattern=r"^[\w.:/-]{1,100}$")
    directory: str = Field(default="", max_length=1024)
    cache_mib: int = Field(default=512, ge=1, le=8192)
    ttl_hours: int = Field(default=24, ge=1, le=720)
    mask: bool = False
    compact_mcp: bool = True

    @field_validator("endpoint")
    @classmethod
    def local_only(cls, value: str):
        if (
            not re.fullmatch(r"http://(127\.0\.0\.1|localhost):[0-9]{1,5}", value)
            or not 0 < int(value.rsplit(":", 1)[1]) <= 65535
        ):
            raise ValueError("仅支持本机 Ollama 地址，如 http://127.0.0.1:11434")
        return value.replace("localhost", "127.0.0.1")


class Region(BaseModel):
    id: str
    bbox: BBox
    text: str
    ocr_score: float
    role: str = "text"
    source: Literal["ocr"] = "ocr"
    status: Literal["observed"] = "observed"


class Suggestion(BaseModel):
    text: str = Field(max_length=1024)
    reason: str = Field(max_length=500)
    status: Literal["inferred", "unknown"]
    evidence: list[str] = Field(default_factory=list, max_length=64)
    source: Literal["vlm"] = "vlm"


class Document(BaseModel):
    schema_version: str = VERSION
    image_id: str
    image_hash: str
    config_hash: str
    engine: str = OCR
    name: str
    size: tuple[int, int]
    kind: str
    regions: list[Region]
    created_at: float
    expires_at: float
    elapsed_ms: int
    warnings: list[str] = Field(default_factory=list)
    parent_id: str | None = None
