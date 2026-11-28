// src/contexts/ScreenStreamModalContext.tsx
import React, { createContext, useContext, useMemo, useRef, useState } from "react";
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
  const [origin, setOrigin] = useState<DOMRect>();
  const openerRef = useRef<HTMLElement | null>(null);

  const value = useMemo(() => {
    const open = (event?: React.MouseEvent<HTMLButtonElement>) => {
      openerRef.current = event?.currentTarget ??
        (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      if (event && event.detail > 0) {
        setOrigin(event.currentTarget.getBoundingClientRect());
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
      <ScreenStreamModal isOpen={isOpen} motionAnchor={origin} returnFocusRef={openerRef} onClose={() => setIsOpen(false)} />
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
