'use client';
import { createContext } from 'react';
import { defaults, type Mode } from './branding';

export const BrandContext = createContext(defaults);
export const ModeContext = createContext<Mode>('dark');
