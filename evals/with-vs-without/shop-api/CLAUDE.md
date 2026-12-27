# Project rules

- TypeScript, ES modules, named exports only. No default exports.
- Money is always an integer number of cents. Never use floating point for money.
- Errors: throw `new AppError(code, message)` from `./errors.js`. Never throw a bare `Error`.
- Logging: use `log.info(event, data)` from `./log.js`. Never use `console.log`.
