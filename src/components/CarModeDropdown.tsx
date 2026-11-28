import { useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import type { SelectableCarMode } from "../contexts/CarModeContext";
export const CAR_MODE_LABELS: Record<SelectableCarMode,string> = {IDLE:"Espera",FOLLOW:"Seguidor",TEST:"Testeo",GOTO:"GOTO"};
export default function CarModeDropdown({value,open,onOpenChange,onSelect,disabled=false,label="Cambiar",excludeCurrent=false}:{
 value:string;open:boolean;onOpenChange:(open:boolean)=>void;onSelect:(mode:SelectableCarMode)=>void;
 disabled?:boolean;label?:string;excludeCurrent?:boolean;
}) {
 const id=useId(),ref=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
 const focusLastOnOpen = useRef(false);
 const menu = useRef<HTMLDivElement>(null);
 const getOptions = () => Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
 useEffect(()=>{
  if(!open)return;
  const outside=(event:PointerEvent)=>{if(event.target instanceof Node&&!ref.current?.contains(event.target))onOpenChange(false)};
  window.addEventListener("pointerdown",outside);
  return()=>window.removeEventListener("pointerdown",outside);
 },[open,onOpenChange]);
 function keyboard(event:KeyboardEvent<HTMLDivElement>){
  if (open && (event.key === "Escape" || (event.key === "Tab" && event.shiftKey && event.target !== trigger.current))) {
   event.preventDefault();
   event.stopPropagation();
   trigger.current?.focus();
   onOpenChange(false);
   return;
  }
  if(!["ArrowDown","ArrowUp","Home","End"].includes(event.key))return;
  if (disabled || (!open && event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
  event.preventDefault();
  if (!open) {
   focusLastOnOpen.current = event.key === "ArrowUp";
   onOpenChange(true);
   return;
  }
  const options = getOptions();
  const current=options.indexOf(document.activeElement as HTMLButtonElement);
  const index=event.key==="Home"?0:event.key==="End"?options.length-1:event.key==="ArrowUp"?(current<=0?options.length-1:current-1):(current+1)%options.length;
  options[index]?.focus();
 }
 useLayoutEffect(() => {
  if (!open) return;
  const options = getOptions();
  options[focusLastOnOpen.current ? options.length - 1 : 0]?.focus();
  focusLastOnOpen.current = false;
 }, [open]);
 return <div className="home-mode-dropdown" ref={ref} onKeyDown={keyboard} onBlur={(event) => {
  if (open && !event.currentTarget.contains(event.relatedTarget)) onOpenChange(false);
 }}>
  <button ref={trigger} type="button" className="home-floating-dropdown" aria-label={label === "Cambiar" ? "Cambiar modo" : `${label}, cambiar modo`} aria-haspopup="menu" aria-controls={open?id:undefined} aria-expanded={open} disabled={disabled} onClick={()=>onOpenChange(!open)}>
   <span>{label}</span><svg className="home-dropdown-chevron" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{transform:open?"rotate(180deg)":undefined}}><path d="m6 9 6 6 6-6"/></svg>
  </button>
  {open&&<div ref={menu} id={id} className="home-mode-options" role="menu" aria-label="Modos disponibles">{(["IDLE","FOLLOW","TEST","GOTO"] as const).filter(mode=>!excludeCurrent||mode!==value).map(mode=>
   <button key={mode} type="button" role="menuitemradio" tabIndex={-1} aria-checked={mode===value} className="home-mode-option" disabled={disabled} onClick={()=>{trigger.current?.focus();onOpenChange(false);onSelect(mode)}}>
    <span>{CAR_MODE_LABELS[mode]}</span><span aria-hidden="true">{mode===value?"✓":mode}</span>
   </button>)}</div>}
 </div>;
}
