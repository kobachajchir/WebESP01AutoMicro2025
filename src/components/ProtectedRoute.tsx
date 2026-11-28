import { useUser } from "../contexts/UserContext";
import { Navigate } from "react-router-dom";

export const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useUser();

  return user ? <>{children}</> : <Navigate to="/login" replace />;
};
