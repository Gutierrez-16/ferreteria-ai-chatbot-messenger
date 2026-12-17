export interface ILogger {
  info(objOrMsg: Record<string, unknown> | string, msg?: string): void;
  warn(objOrMsg: Record<string, unknown> | string, msg?: string): void;
  error(objOrMsg: Record<string, unknown> | string, msg?: string): void;
  debug(objOrMsg: Record<string, unknown> | string, msg?: string): void;
}
