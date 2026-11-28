// src/components/ScreenStreamModal.tsx
import { useId, useRef, type RefObject } from "react";
import { useScreenStreamKeyboard, type ScreenStreamKeyboardActions } from "../hooks/useScreenStreamKeyboard";
import Modal from "./modal";
import ScreenStreamWorkspace from "./ScreenStreamWorkspace";

interface ScreenStreamModalProps {
 isOpen: boolean;
 onClose: () => void;
 motionAnchor?: DOMRect;
 returnFocusRef?: RefObject<HTMLElement | null>;
}

export default function ScreenStreamModal({
 isOpen,
 onClose,
 motionAnchor,
 returnFocusRef,
}: ScreenStreamModalProps) {
 const keyboardScopeRef = useRef<HTMLDivElement | null>(null);
 const keyboardActionsRef = useRef<ScreenStreamKeyboardActions | null>(null);
 const heading = useId();
 useScreenStreamKeyboard({
 enabled: isOpen,
 scopeRef: keyboardScopeRef,
 actionsRef: keyboardActionsRef,
 });

 return (
 <Modal
 isOpen={isOpen}
 onClose={onClose}
 closeOnOverlayClick={true}
 keyboardScopeRef={keyboardScopeRef}
 ariaLabelledBy={heading}
 motionPreset="oled"
 motionAnchor={motionAnchor}
 returnFocusRef={returnFocusRef}
 containerClassnames="oled-live-dialog"
 >
 <h2 className="oled-live-heading" id={heading}>Pantalla en vivo</h2>
 {isOpen && <ScreenStreamWorkspace isModal keyboardActionsRef={keyboardActionsRef} />}
 </Modal>
 );
}
