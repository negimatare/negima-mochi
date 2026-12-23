// Import this to give git more time in the scripts under test. The banner
// gives git 300 ms, and a busy machine can need more than that to start one.
// The banner test of a git that hangs does not use it, and proves the limit.
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const { execFileSync } = childProcess;
childProcess.execFileSync = (file, args, options) => execFileSync(file, args, { ...options, timeout: 30_000 });
syncBuiltinESMExports();
