from dataclasses import dataclass
from enum import Enum
from typing import Optional


class VerificationStatus(str, Enum):
    SUCCESS_VERIFIED = "SUCCESS_VERIFIED"
    ACCESS_FORBIDDEN = "ACCESS_FORBIDDEN"
    CHALLENGE_REQUIRED = "CHALLENGE_REQUIRED"
    VALIDATION_REQUIRED = "VALIDATION_REQUIRED"
    INVALID_CREDENTIALS = "INVALID_CREDENTIALS"
    ALREADY_VERIFIED = "ALREADY_VERIFIED"
    SKIPPED_NO_PASSWORD = "SKIPPED_NO_PASSWORD"
    ERROR = "ERROR"


@dataclass
class Account:
    email: str
    password: str
    proxy: Optional[str] = None
    is_fallback_password: bool = False
    source_line: int = 0

    def mask_password(self) -> str:
        if not self.password:
            return "<NO PASSWORD>"
        if len(self.password) <= 4:
            return "****"
        return self.password[:2] + "*" * (len(self.password) - 4) + self.password[-2:]
