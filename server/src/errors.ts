export class InvalidCursorError extends Error {
  constructor() {
    super("Invalid session cursor");
    this.name = "InvalidCursorError";
  }
}
