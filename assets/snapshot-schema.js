export default {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "properties": {
    "schemaVersion": {
      "const": 1
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "updatedAt": {
      "type": "string",
      "format": "date-time"
    },
    "apps": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9-]{0,79}$"
          },
          "name": {
            "type": "string",
            "maxLength": 100,
            "minLength": 1
          },
          "aliases": {
            "type": "array",
            "items": {
              "type": "string",
              "maxLength": 100,
              "minLength": 1
            },
            "maxItems": 30
          },
          "status": {
            "type": "string",
            "enum": [
              "planning",
              "development",
              "released",
              "on_hold",
              "archived"
            ]
          },
          "summary": {
            "type": "string",
            "maxLength": 2000
          },
          "next": {
            "type": "string",
            "maxLength": 2000
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          }
        },
        "required": [
          "id",
          "name",
          "aliases",
          "status",
          "summary",
          "next",
          "revision"
        ],
        "additionalProperties": false
      },
      "maxItems": 1000
    },
    "entries": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9-]{0,79}$"
          },
          "appId": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9-]{0,79}$"
          },
          "kind": {
            "type": "string",
            "enum": [
              "idea",
              "implemented",
              "tuning",
              "planned",
              "issue"
            ]
          },
          "title": {
            "type": "string",
            "maxLength": 150,
            "minLength": 1
          },
          "summary": {
            "type": "string",
            "maxLength": 2000
          },
          "tags": {
            "type": "array",
            "items": {
              "type": "string",
              "maxLength": 60,
              "minLength": 1
            },
            "maxItems": 30
          },
          "state": {
            "type": "string",
            "enum": [
              "active",
              "resolved",
              "archived"
            ]
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          },
          "createdAt": {
            "type": "string",
            "format": "date-time"
          },
          "updatedAt": {
            "type": "string",
            "format": "date-time"
          }
        },
        "required": [
          "id",
          "appId",
          "kind",
          "title",
          "summary",
          "tags",
          "state",
          "revision",
          "createdAt",
          "updatedAt"
        ],
        "additionalProperties": false
      },
      "maxItems": 20000
    },
    "changes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9-]{0,79}$"
          },
          "at": {
            "type": "string",
            "format": "date-time"
          },
          "targetIds": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z][a-z0-9-]{0,79}$"
            },
            "minItems": 1
          },
          "kind": {
            "type": "string",
            "enum": [
              "patch"
            ]
          },
          "summary": {
            "type": "string",
            "maxLength": 2000
          },
          "patchHash": {
            "type": "string",
            "pattern": "^[a-f0-9]{64}$"
          }
        },
        "required": [
          "id",
          "at",
          "targetIds",
          "kind",
          "summary",
          "patchHash"
        ],
        "additionalProperties": false
      },
      "maxItems": 20000
    }
  },
  "required": [
    "schemaVersion",
    "revision",
    "updatedAt",
    "apps",
    "entries",
    "changes"
  ],
  "additionalProperties": false
};
