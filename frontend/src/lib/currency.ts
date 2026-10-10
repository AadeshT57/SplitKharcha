import { createContext, useContext } from 'react';

/** Currency for <Money> inside a group; defaults to INR. */
export const CurrencyContext = createContext('INR');
export const useCurrency = () => useContext(CurrencyContext);
