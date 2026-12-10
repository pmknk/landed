import {
    Controller,
    Headers,
    HttpCode,
    HttpStatus,
    Param,
    Post,
    Req,
    UnsupportedMediaTypeException,
    type RawBodyRequest,
} from '@nestjs/common';
import type { Request } from 'express';
import type { WaitHookAnswer } from '@landed/contracts';
import { ReceiveWaitHook } from '@landed/run';
import { Public } from '../../../common/auth/public.decorator';

/**
 * A Wait block's webhook, called by CI or another system rather than a signed-in person: the
 * call proves itself with `X-Landed-Signature: sha256=<HMAC-SHA256 of the body>` under the
 * hook's secret. 404 for an unknown token, 401 for a wrong signature, 400 for a body that is
 * not JSON; otherwise 200 with how many waiting tickets it moved on.
 */
@Controller('hooks/wait')
export class WaitHooksController {
    constructor(private readonly receiveWaitHook: ReceiveWaitHook) {}

    @Public()
    @Post(':token')
    @HttpCode(HttpStatus.OK)
    receive(
        @Param('token') token: string,
        @Req() request: RawBodyRequest<Request>,
        @Headers('x-landed-signature') signature: string | undefined,
    ): Promise<WaitHookAnswer> {
        if (!request.is('application/json') || request.rawBody === undefined) {
            throw new UnsupportedMediaTypeException();
        }
        return this.receiveWaitHook.execute({ token, body: request.rawBody, signature });
    }
}
