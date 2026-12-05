import raw from '../../service-usage.json' with {type: 'json'};
import {prepare, query} from '../../usage.js';

const data = prepare(raw);

export default async req => {
  if (req.method !== 'GET') return new Response('Use GET', {status: 405});
  const {status, body} = query(data, new URL(req.url).searchParams);
  return Response.json(body, {status});
};

export const config = {path: '/api/usage'};
