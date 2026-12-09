import { EmailAddress as EmailAddressSchema } from '@landed/contracts';
import { InvalidEmailAddress } from '../identity.errors';

/** A normalized email address: trimmed and lower-cased by the shared `EmailAddress` schema. */
export class EmailAddress {
    private constructor(readonly value: string) {}

    /** Normalizes and checks an address as typed; anything invalid throws `InvalidEmailAddress`. */
    static parse(raw: string): EmailAddress {
        const parsed = EmailAddressSchema.safeParse(raw);
        if (!parsed.success) {
            throw new InvalidEmailAddress();
        }
        return new EmailAddress(parsed.data);
    }

    /** The part after the last `@`, e.g. `agency.pl` for `ana@agency.pl`. */
    get domain(): string {
        return this.value.slice(this.value.lastIndexOf('@') + 1);
    }

    equals(other: EmailAddress): boolean {
        return this.value === other.value;
    }
}
