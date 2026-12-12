/** Remplaçant mobile de « https » : seul `new Agent({ rejectUnauthorized })` est utilisé. */
export class Agent {
  constructor(public readonly options: { rejectUnauthorized?: boolean } = {}) {}
}
export default { Agent };
