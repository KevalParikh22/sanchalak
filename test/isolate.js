// Import first, before any ../src module: src/util.js reads SANCHALAK_HOME once, when it loads,
// and static imports run before the test file's own code, so calling isolateHome() later is too late.
import { isolateHome } from './helpers.js';

isolateHome();
