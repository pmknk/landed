import { createRootRouteWithContext } from '@tanstack/react-router';
import { rootRouteOptions, type RouterContext } from '@landed/web-shell';

export const Route = createRootRouteWithContext<RouterContext>()(rootRouteOptions);
