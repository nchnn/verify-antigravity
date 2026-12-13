import ctypes
import sys


class SystemKeepAwake:
    ES_CONTINUOUS = 0x80000000
    ES_SYSTEM_REQUIRED = 0x00000001

    def __init__(self, enabled: bool = True):
        self.enabled = bool(enabled)
        self.active = False

    def __enter__(self):
        if self.enabled and sys.platform == "win32":
            try:
                ctypes.windll.kernel32.SetThreadExecutionState(
                    self.ES_CONTINUOUS | self.ES_SYSTEM_REQUIRED
                )
                self.active = True
            except Exception:
                self.active = False
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        if self.active and sys.platform == "win32":
            try:
                ctypes.windll.kernel32.SetThreadExecutionState(self.ES_CONTINUOUS)
            except Exception:
                pass
            self.active = False
        return False
