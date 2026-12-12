import { cache } from 'react';
import { getSeasons as loadSeasons } from './seasons';

export const getSeasons = cache(loadSeasons);
