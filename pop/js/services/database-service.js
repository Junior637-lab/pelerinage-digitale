(function (global) {
  "use strict";

  function table(tableName) {
    if (!tableName || typeof tableName !== "string") {
      throw new Error("Le nom de la table est requis.");
    }
    return tableName;
  }

  function removeUndefined(values) {
    if (!values || typeof values !== "object") return values;
    return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
  }

  function requireFilters(filters) {
    if (!filters || typeof filters !== "object" || Object.keys(filters).length === 0) {
      throw new Error("Un filtre est obligatoire pour modifier ou supprimer des lignes.");
    }
    return filters;
  }

  const database = {
    async read(tableName, options) {
      const settings = options || {};
      return global.PelerSupabase.runRequest(() => {
        let query = global.PelerSupabase.client.from(table(tableName)).select(settings.columns || "*");
        if (settings.filters) {
          Object.entries(settings.filters).forEach(([column, value]) => {
            query = query.eq(column, value);
          });
        }
        if (settings.order) query = query.order(settings.order.column, { ascending: settings.order.ascending !== false });
        if (Number.isInteger(settings.limit)) query = query.limit(settings.limit);
        if (Number.isInteger(settings.offset)) query = query.range(settings.offset, settings.offset + (settings.limit || 1000) - 1);
        return query;
      });
    },

    async create(tableName, values) {
      return global.PelerSupabase.runRequest(() =>
        global.PelerSupabase.client
          .from(table(tableName))
          .insert(removeUndefined(values))
          .select()
      );
    },

    async createPublicRegistration(values) {
      return global.PelerSupabase.runRequest(() =>
        global.PelerSupabase.client
          .from("pilgrims")
          .insert(removeUndefined(values))
      );
    },

    async upsert(tableName, values, onConflict) {
      return global.PelerSupabase.runRequest(() =>
        global.PelerSupabase.client
          .from(table(tableName))
          .upsert(removeUndefined(values), { onConflict })
      );
    },

    async update(tableName, values, filters) {
      const safeFilters = requireFilters(filters);
      return global.PelerSupabase.runRequest(() => {
        let query = global.PelerSupabase.client
          .from(table(tableName))
          .update(removeUndefined(values));
        Object.entries(safeFilters).forEach(([column, value]) => {
          query = query.eq(column, value);
        });
        return query.select();
      });
    },

    async remove(tableName, filters) {
      const safeFilters = requireFilters(filters);
      return global.PelerSupabase.runRequest(() => {
        let query = global.PelerSupabase.client
          .from(table(tableName))
          .delete();
        Object.entries(safeFilters).forEach(([column, value]) => {
          query = query.eq(column, value);
        });
        return query;
      });
    }
  };

  global.PelerDatabase = Object.freeze(database);
})(window);
