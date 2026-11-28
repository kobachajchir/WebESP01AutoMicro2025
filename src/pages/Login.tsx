// src/pages/Login.tsx
import { Link } from "react-router-dom";
import { useState } from "react";
import PinScreen from "../components/PinScreen";
import { useUser } from "../contexts/UserContext";

export default function Login() {
  const { login, loginDebug, sessionNotice } = useUser();
  const [debug, setDebug] = useState(false);
  const [debugPending, setDebugPending] = useState(false);

  async function submitDebug(pin: string) {
    setDebugPending(true);
    try {
      return await loginDebug(pin);
    } finally {
      setDebugPending(false);
    }
  }

  return (
    <PinScreen
      kicker={debug ? "Depuración Wi-Fi" : "Acceso al vehículo"}
      title={debug ? "Acceso local ESP01" : "Ingresar PIN"}
      subtitle={debug
        ? "Ingresá el PIN de depuración del ESP01. Los ajustes Wi-Fi duran hasta que se cierre la sesión."
        : "Usá el PIN del STM32/F4 para acceder al vehículo."}
      submitLabel={debug ? "Entrar al ESP01" : "Ingresar"}
      digitsCount={4}
      canClose={false}
      onSubmit={debug ? submitDebug : login}
      idleMessage={debug ? "Ingresá los 4 dígitos del PIN de depuración." : sessionNotice ?? "Ingresá los 4 dígitos del PIN de acceso."}
      errorMessage={debug ? "No se pudo validar el PIN con el ESP01." : "No se pudo validar el PIN con el STM32."}
      footer={<div className="mt-4 flex flex-col items-center gap-3 text-sm text-[var(--ui-accent)]">
        <button type="button" disabled={debugPending} className="underline-offset-4 hover:underline" onClick={() => setDebug((value) => !value)}>
          {debug ? "Volver al acceso del vehículo" : "Acceso local ESP01"}
        </button>
        <Link className="underline-offset-4 hover:underline" to="/oled-biblioteca">Biblioteca y simulador OLED</Link>
      </div>}
      compactInvalidPinError
      loadingMessage={debug ? "Validando el acceso local…" : "Validando y confirmando la sesión…"}
    />
  );
}
