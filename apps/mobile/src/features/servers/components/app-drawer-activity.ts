import { createContext } from "react";
import { makeMutable, type SharedValue } from "react-native-reanimated";

export const AppDrawerShownOnUIContext = createContext<SharedValue<boolean>>(makeMutable(false));
