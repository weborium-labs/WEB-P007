import { useEffect } from "react";
import { useToast } from "../../context/ToastContext";
import { useAuthStore } from "../../store/auth.store";
import { connectNotificationStream, emitNotificationEvent } from "../../services/notification.service";

const NotificationStreamBridge = () => {
    const isAuthed = useAuthStore((s) => !!s.user);
    const { addToast } = useToast(); // stable, so the effect won't re-run

    useEffect(() => {
        if (!isAuthed) return;
        return connectNotificationStream((e) => {
            if (e.type === "created") addToast(e.notification.message, "info", 4000, e.notification.title);
            emitNotificationEvent(e); // let pages react too
        });
    }, [isAuthed, addToast]);

    return null;
};

export default NotificationStreamBridge;