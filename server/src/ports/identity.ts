/** Who the server is to other services of its host. */
export interface Identity {
  /** A bearer token for the service that `resource` names. */
  accessToken(resource: string): Promise<string>;
}
