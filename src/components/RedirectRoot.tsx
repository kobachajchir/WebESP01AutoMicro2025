import { useUser } from "../contexts/UserContext";
import { Navigate } from "react-router-dom";

export default function RedirectRoot() {
  const { user } = useUser();
  return user ? (
    <Navigate to="/home" replace />
  ) : (
    <Navigate to="/login" replace />
  );
}
