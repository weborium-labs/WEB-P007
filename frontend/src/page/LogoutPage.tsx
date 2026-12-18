import { useEffect, useState } from "react"
import { logout } from "../services/auth.service";
import { useNavigate } from "react-router-dom";
import { useAuthStore } from "../store/auth.store";

const LogoutPage = () => {

    const [isLoggingOut, setIsLoggingOut] = useState(false);

    const navigate = useNavigate();

    const clearAuth = useAuthStore((s) => s.clearAuth);

    const handleLogout = async () => {
        if (isLoggingOut) return;
        setIsLoggingOut(true);

        try {
            await logout();
        } catch {
            // The local session is cleared below even when the request fails.
        } finally {
            clearAuth();
        }

        navigate('/auth/login', { replace: true });
    };

    useEffect(() => {
        handleLogout();
    }, [])
    return (
        <div className="flex w-screen h-screen items-center justify-center">
            Signing out...
        </div>
    )
}

export default LogoutPage
