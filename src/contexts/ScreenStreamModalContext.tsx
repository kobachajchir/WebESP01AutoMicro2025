// src/contexts/ScreenStreamModalContext.tsx
import React, { createContext, useContext, useMemo, useState } from "react";
import ScreenStreamModal from "../components/ScreenStreamModal";

type ScreenStreamModalContextValue = {
  isOpen: boolean;
  open: (event?: React.MouseEvent<HTMLButtonElement>) => void;
  close: () => void;
  toggle: (event?: React.MouseEvent<HTMLButtonElement>) => void;
};

const ScreenStreamModalContext =
  createContext<ScreenStreamModalContextValue | null>(null);

export function ScreenStreamModalProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [origin, setOrigin] = useState<string>();

  const value = useMemo(() => {
    const open = (event?: React.MouseEvent<HTMLButtonElement>) => {
      if (event && event.detail > 0) {
        const box = event.currentTarget.getBoundingClientRect();
        const x = 100 * (box.left + box.width / 2) / window.innerWidth;
        const y = 100 * (box.top + box.height / 2) / window.innerHeight;
        setOrigin(x + "% " + y + "%");
      } else {
        setOrigin(undefined);
      }
      setIsOpen(true);
    };
    return {
      isOpen,
      open,
      close: () => setIsOpen(false),
      toggle: (event?: React.MouseEvent<HTMLButtonElement>) => isOpen ? setIsOpen(false) : open(event),
    };
  }, [isOpen]);

  return (
    <ScreenStreamModalContext.Provider value={value}>
      {children}
      <ScreenStreamModal isOpen={isOpen} motionOrigin={origin} onClose={() => setIsOpen(false)} />
    </ScreenStreamModalContext.Provider>
  );
}

export function useScreenStreamModal() {
  const ctx = useContext(ScreenStreamModalContext);
  if (!ctx) {
    throw new Error(
      "useScreenStreamModal debe usarse dentro de ScreenStreamModalProvider",
    );
  }
  return ctx;
}
