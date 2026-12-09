import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AuthenticatedWorker } from '@landed/worker';
import type { WorkerRequest } from './worker-token.guard';

/** The worker the worker token guard authenticated for this request. */
export const CurrentWorker = createParamDecorator(
    (_data: unknown, context: ExecutionContext): AuthenticatedWorker => {
        const { worker } = context.switchToHttp().getRequest<WorkerRequest>();
        if (worker === undefined) {
            throw new Error('@CurrentWorker() is used on a route the worker guard did not check.');
        }
        return worker;
    },
);
