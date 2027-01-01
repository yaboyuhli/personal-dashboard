import { localProgram, type LocalPrograms } from './local-program';

export const claude = (options: LocalPrograms) => localProgram('Claude', options);
