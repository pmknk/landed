import { SetMetadata } from '@nestjs/common';

/** The metadata key `@Public()` sets; the session guard reads it. */
export const IS_PUBLIC = 'landed:public';

/** Lets a request without a session reach this route (or every route of this controller). */
export const Public = () => SetMetadata(IS_PUBLIC, true);
