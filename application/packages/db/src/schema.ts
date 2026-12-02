import { integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';

export const users = pgTable('User', {
  id: text('id').primaryKey(),
});

export const todoItems = pgTable('TodoItem', {
  id: uuid('id').defaultRandom().primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  userId: text('userId').notNull(),
  status: text('status').notNull().default('PENDING'),
  createdAt: timestamp('createdAt', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updatedAt', { withTimezone: true })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

export const usersRelations = relations(users, ({ many }) => ({
  todoItems: many(todoItems),
}));

export const todoItemsRelations = relations(todoItems, ({ one }) => ({
  user: one(users, { fields: [todoItems.userId], references: [users.id] }),
}));

export const storefrontProducts = pgTable('StorefrontProduct', {
  sku: text('sku').primaryKey(),
  name: text('name').notNull(),
  unitPriceCents: integer('unitPriceCents').notNull(),
  currency: text('currency').notNull(),
  stock: integer('stock').notNull(),
});

export const storefrontDrafts = pgTable('StorefrontDraft', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: text('userId').notNull(),
  sku: text('sku').notNull(),
  product: text('product').notNull(),
  quantity: integer('quantity').notNull(),
  totalCents: integer('totalCents').notNull(),
  currency: text('currency').notNull(),
  createdAt: timestamp('createdAt', { withTimezone: true }).defaultNow().notNull(),
});

export const storefrontOrders = pgTable('StorefrontOrder', {
  id: uuid('id').primaryKey(),
  userId: text('userId').notNull(),
  sku: text('sku').notNull(),
  product: text('product').notNull(),
  quantity: integer('quantity').notNull(),
  totalCents: integer('totalCents').notNull(),
  currency: text('currency').notNull(),
  stockRemaining: integer('stockRemaining').notNull(),
  confirmedAt: timestamp('confirmedAt', { withTimezone: true }).defaultNow().notNull(),
});
