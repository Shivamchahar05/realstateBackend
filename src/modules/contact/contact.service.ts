import { ContactMessage } from '../../db/models/index.js';
import type { ContactTopic } from '../../db/models/contact-message.model.js';
import { NotFoundError } from '../../common/errors/AppError.js';

export const contactService = {
  async create(input: {
    name: string;
    email: string;
    phone: string | null;
    topic: ContactTopic;
    message: string;
  }) {
    const row = await ContactMessage.create(input);
    return { id: row.id };
  },

  async list(params: { page: number; limit: number; skip: number }) {
    const { rows, count } = await ContactMessage.findAndCountAll({
      order: [['createdAt', 'DESC']],
      offset: params.skip,
      limit: params.limit,
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        phone: row.phone,
        topic: row.topic,
        message: row.message,
        createdAt: row.createdAt,
      })),
      total: count,
      page: params.page,
      limit: params.limit,
    };
  },

  async remove(id: string) {
    const row = await ContactMessage.findByPk(id);
    if (!row) throw new NotFoundError('Message');
    await row.destroy();
    return { id, deleted: true };
  },
};
