from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from web.run_manager import get_run_manager

router = APIRouter()


@router.websocket("/ws/events")
async def websocket_events(ws: WebSocket):
    await ws.accept()
    run_mgr = get_run_manager()
    run_mgr.register_ws(ws)
    try:
        await ws.send_json({"type": "run_status", "snapshot": run_mgr.get_status()})
        while True:
            msg = await ws.receive_text()
            if msg == "ping":
                await ws.send_json({"type": "pong"})
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        run_mgr.unregister_ws(ws)
