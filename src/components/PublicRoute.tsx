// PublicRoute.tsx
import React from "react";
import { Navigate } from "react-router-dom";
import { useUser } from "../contexts/UserContext";

export const PublicRoute: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useUser();

  return !user ? <>{children}</> : <Navigate to="/home" replace />;
};
