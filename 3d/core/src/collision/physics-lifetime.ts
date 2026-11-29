import {FIXED_DT} from '../fixed-clock.js';

/** Hard budget for each dynamic remain, in simulated (not wall-clock)
 * time. The deadline does not depend on contact, sleep or velocity. */
export const REMAINS_MAX_DYNAMIC_SECONDS=5;
export const REMAINS_MAX_DYNAMIC_TICKS=Math.ceil(REMAINS_MAX_DYNAMIC_SECONDS/FIXED_DT);
export const remainsDeadline=(age:number):boolean=>age>=REMAINS_MAX_DYNAMIC_TICKS;
