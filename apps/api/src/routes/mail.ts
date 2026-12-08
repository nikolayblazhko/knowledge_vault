import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { logAudit, requireSystemAdmin, requireUser } from '../auth.js';
import { parseInput } from '../http.js';
import {
  getMailSettings,
  mailSettingsPatchSchema,
  saveMailSettings,
  sendTestMail,
} from '../mail.js';

const testMailSchema = z.object({
  to: z.string().trim().email('Укажите корректный адрес получателя').max(254).optional(),
});

export default async function mailRoutes(app: FastifyInstance): Promise<void> {
  app.get('/admin/mail', async (request) => {
    const user = await requireUser(request);
    await requireSystemAdmin(user.id);
    return { settings: await getMailSettings() };
  });

  app.patch('/admin/mail', async (request) => {
    const user = await requireUser(request);
    await requireSystemAdmin(user.id);
    const patch = parseInput(mailSettingsPatchSchema, request.body);
    const settings = await saveMailSettings(patch, user.id);
    await logAudit(request, user.id, 'system.mail.update', 'system_settings', {
      host: settings.host,
      port: settings.port,
      secure: settings.secure,
      username: settings.username,
      fromAddress: settings.fromAddress,
      passwordChanged: patch.password !== undefined && patch.password !== '',
    });
    return { settings };
  });

  app.post('/admin/mail/test', async (request) => {
    const user = await requireUser(request);
    await requireSystemAdmin(user.id);
    const body = parseInput(testMailSchema, request.body ?? {});
    const to = body.to ?? user.email;
    await sendTestMail(to);
    await logAudit(request, user.id, 'system.mail.test', 'system_settings', { to });
    return { ok: true, to };
  });
}
