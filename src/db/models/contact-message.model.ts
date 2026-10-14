import {
  DataTypes,
  Model,
  type CreationOptional,
  type InferAttributes,
  type InferCreationAttributes,
} from 'sequelize';
import { createId } from '../../common/utils/id.js';
import { sequelize } from '../sequelize.js';

export const CONTACT_TOPICS = ['Buying', 'Selling', 'Other'] as const;
export type ContactTopic = (typeof CONTACT_TOPICS)[number];

export class ContactMessage extends Model<
  InferAttributes<ContactMessage>,
  InferCreationAttributes<ContactMessage>
> {
  declare id: CreationOptional<string>;
  declare name: string;
  declare email: string;
  declare phone: string | null;
  declare topic: ContactTopic;
  declare message: string;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

ContactMessage.init(
  {
    id: {
      type: DataTypes.STRING(30),
      primaryKey: true,
      defaultValue: () => createId(),
    },
    name: { type: DataTypes.STRING(80), allowNull: false },
    email: { type: DataTypes.STRING(180), allowNull: false },
    phone: { type: DataTypes.STRING(20), allowNull: true },
    topic: {
      type: DataTypes.STRING(20),
      allowNull: false,
      validate: { isIn: [CONTACT_TOPICS as unknown as string[]] },
    },
    message: { type: DataTypes.TEXT, allowNull: false },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'contact_messages',
    indexes: [{ fields: ['created_at'] }],
  },
);
