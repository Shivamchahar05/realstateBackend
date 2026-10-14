import {
  DataTypes,
  Model,
  type CreationOptional,
  type InferAttributes,
  type InferCreationAttributes,
} from 'sequelize';
import { createId } from '../../common/utils/id.js';
import { sequelize } from '../sequelize.js';

export class SavedProperty extends Model<
  InferAttributes<SavedProperty>,
  InferCreationAttributes<SavedProperty>
> {
  declare id: CreationOptional<string>;
  declare userId: string;
  declare propertyId: string;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

SavedProperty.init(
  {
    id: {
      type: DataTypes.STRING(30),
      primaryKey: true,
      defaultValue: () => createId(),
    },
    userId: {
      type: DataTypes.STRING(30),
      allowNull: false,
      field: 'user_id',
    },
    propertyId: {
      type: DataTypes.STRING(30),
      allowNull: false,
      field: 'property_id',
    },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'saved_properties',
    indexes: [
      { fields: ['user_id'] },
      { fields: ['property_id'] },
      {
        unique: true,
        fields: ['user_id', 'property_id'],
        name: 'saved_properties_user_property_unique',
      },
    ],
  },
);
