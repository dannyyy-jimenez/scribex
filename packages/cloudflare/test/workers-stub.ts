/** Stand-in so Vitest can import the site worker without the Workers runtime. */
export class DurableObject {
  constructor(public ctx: unknown, public env: unknown) {}
}
