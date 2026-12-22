export class OpenRouterError extends Error {
  readonly status: number;
  readonly code: string;
  readonly providerDetails?: string;

  constructor(input: {
    message: string;
    status: number;
    code: string;
    providerDetails?: string;
  }) {
    super(input.message);
    this.name = "OpenRouterError";
    this.status = input.status;
    this.code = input.code;
    this.providerDetails = input.providerDetails;
  }
}
