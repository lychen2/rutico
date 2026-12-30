import { createContext, useContext } from "react";

export const PhoneContext = createContext(false);
export const usePhoneShell = () => useContext(PhoneContext);
