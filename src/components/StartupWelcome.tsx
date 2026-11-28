import { useEffect, useRef, useState, type PropsWithChildren } from "react";
import { createPortal } from "react-dom";

import autoMicroLogo from "../assets/LogoDashboardV2.webp";
import "./StartupWelcome.css";

export default function StartupWelcome({ children }: PropsWithChildren) {
  const [visible, setVisible] = useState(true);
  const [logoReady, setLogoReady] = useState(false);
  const logoRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    if (logoRef.current?.complete && logoRef.current.naturalWidth > 0) {
      setLogoReady(true);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    const dismiss = () => setVisible(false);
    const timeout = window.setTimeout(dismiss, 1500);
    window.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("keydown", dismiss, true);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("keydown", dismiss, true);
    };
  }, [visible]);

  return (
    <>
      {children}
      {visible && createPortal(
        <div
          aria-hidden="true"
          className="startup-welcome"
          data-ready={logoReady}
          onAnimationEnd={event => {
            if (event.target === event.currentTarget && event.animationName === "startup-welcome-veil-out") {
              setVisible(false);
            }
          }}
        >
          <div aria-hidden="true" className="startup-welcome__logo">
            <img
              alt=""
              decoding="async"
              height={512}
              onError={() => setVisible(false)}
              onLoad={() => setLogoReady(true)}
              ref={logoRef}
              src={autoMicroLogo}
              width={768}
            />
            <span className="startup-welcome__brand">AutoMicro</span>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
