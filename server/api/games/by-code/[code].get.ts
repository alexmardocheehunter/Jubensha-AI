import { defineHandler } from 'nitro';
import { RoomCodeSchema } from '@jubensha/shared';
import { route, badRequest } from '../../../lib/http';
import { appDb, optionalUserId, param } from '../../../lib/route-helpers';
import { getJoinPreview } from '../../../services/games';

export default defineHandler(
  route(async (event) => {
    const db = await appDb();
    const parsed = RoomCodeSchema.safeParse(param(event, 'code'));
    if (!parsed.success) throw badRequest('Code de salle invalide.', 'invalid_code');
    return getJoinPreview(db, parsed.data, await optionalUserId(event));
  }),
);
