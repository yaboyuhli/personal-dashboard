import { localProgram, type LocalPrograms } from './local-program';

export const gemini = (options: LocalPrograms) => localProgram('Gemini', options);
