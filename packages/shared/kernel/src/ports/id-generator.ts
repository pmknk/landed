/** Hands out new ids. Domain code gets ids only through this port, so tests can seed them. */
export interface IdGenerator {
    next(): string;
}
