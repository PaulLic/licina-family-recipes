# How Tanya's Claude writes a recipe into the book

Tanya's Claude (in her Claude project, using code execution) adds or changes recipes by calling one
small web address, the `claude-recipe` Edge Function. It needs two things from the project's
instructions or knowledge:

- the address: `https://<project-ref>.supabase.co/functions/v1/claude-recipe`
- the key: a long random string (the `CLAUDE_RECIPE_KEY` repository secret), sent in the header
  `x-recipe-key`. Anyone with the key can change the book, so it lives only in Tanya's project and
  in the GitHub secret. To change it: new secret, run the "Recipes: deploy Claude function"
  workflow, update Tanya's project.

Claude's code execution must be allowed to reach the internet for this: in Tanya's Claude settings
(Capabilities → code execution and network access), allow the domain `<project-ref>.supabase.co`
(or all domains). Without it, curl fails with a connection or proxy error.

## Rules for Claude

1. **Write the recipe as a JSON file on disk** (`recipe.json`) with code, then send the file.
2. **Send the photo as the file itself** (`-F photo=@photo.jpg`). Never type out or paste
   base64 by hand: it corrupts photos. (`photo_base64` exists only for programs that build the
   request in code.) Shrink big photos to about 1600 px on the long side first; the limit is 5 MB, JPEG or PNG only.
3. **Check the answer** (see below) before telling Tanya it is done.
4. A new recipe is saved as a **draft** unless `"status": "final"` is sent. Drafts are seen only by
   Tanya when signed in; the family see final recipes only.

## The recipe fields

| Field | What | Notes |
|---|---|---|
| `slug` | e.g. `"016-sour-cherry-pita"` | Leave out to add a new recipe (number and slug are made for you). Send it to change an existing one. |
| `title` | the recipe's name | Needed for a new recipe. Up to 200 characters. |
| `alt_title` | another name, e.g. the Serbian or French one | |
| `tag` | `"Family Favourite"`, `"Tanya's Collection"` or `"Tanya's Original"` | Exactly as written, or `""`. |
| `credit` | e.g. `"adapted from Diane Holuigue, Savouring Provence"` | |
| `cuisine` | e.g. `"Serbian"` | |
| `course` | `"Main"`, `"Dessert"`, `"Baking"`, `"Sweets & Biscuits"`, `"Sauce"` … | |
| `ingredients` | list of lines | One ingredient per line. `*Optional jus:*` style emphasis is kept. |
| `method` | list of steps | One step per line, without numbers. |
| `tips` | list of lines | Tanya's tips (chef's tips). |
| `notes` | short text | e.g. `"Makes 12."` |
| `reference_link` | `https://…` | |
| `status` | `"final"` or `"draft"` | A final recipe needs ingredients and method. |
| `new` | `true` | Only to add a second recipe with the same title as an existing one. |

When changing a recipe, send only the fields that change (plus `slug`); the rest stay as they are.
A list you send replaces the whole list.

## Example (code execution, bash)

```bash
# 1. Write the recipe file with code (Python shown), never by hand-typing JSON with quotes in it.
python3 - <<'PY'
import json
recipe = {
  "title": "Sour Cherry Pita",
  "alt_title": "Pita sa višnjama",
  "tag": "Family Favourite",
  "cuisine": "Serbian",
  "course": "Dessert",
  "ingredients": ["500 g filo pastry", "1 kg sour cherries, pitted", "200 g sugar"],
  "method": ["Heat the oven to 180°C.", "Layer the filo with the cherries and sugar.", "Bake 40 minutes."],
  "tips": ["Drain the cherries well or the pastry goes soggy."],
  "status": "final",
}
json.dump(recipe, open("recipe.json", "w", encoding="utf-8"), ensure_ascii=False)
PY

# 2. Send it, with the photo as a file. RECIPE_URL and RECIPE_KEY come from the project instructions.
curl -sS -X POST "$RECIPE_URL" \
  -H "x-recipe-key: $RECIPE_KEY" \
  -F "recipe=@recipe.json;type=application/json" \
  -F "photo=@photo.jpg" \
  -o answer.json -w '%{http_code}\n'
cat answer.json

# 3. Check: the photo the book received is byte-for-byte the one on disk.
python3 - <<'PY'
import json, hashlib
a = json.load(open("answer.json"))
assert a.get("ok"), a
if "photo" in a:
    data = open("photo.jpg", "rb").read()
    assert a["photo"]["bytes"] == len(data), "photo size differs"
    assert a["photo"]["sha256"] == hashlib.sha256(data).hexdigest(), "photo checksum differs"
print("Saved:", a["title"], "as", a["status"], "->", a["path"])
PY
```

To change an existing recipe, put `"slug": "016-sour-cherry-pita"` in `recipe.json` with only the
fields that change. To swap only the photo, send `{"slug": "…"}` and the photo.

## The answer

- `201` added or `200` changed:
  `{"ok": true, "action": "added", "slug": "016-sour-cherry-pita", "number": 16, "title": "…",
  "status": "final", "path": "#/recipe/016-sour-cherry-pita", "has_photo": true,
  "photo": {"bytes": 183422, "sha256": "…"}}`.
  The recipe's address is the book's site followed by `path`
  (Tanya opens it signed in; the family open it through their book link).
- Anything else has `"ok": false` and an `"error"` in plain words:
  `400` a field is wrong (fix it and send again), `401` wrong key, `404` no recipe with that slug,
  `409` a recipe with that title already exists (send its slug to change it), `413` photo too big,
  `500` try again later. Tell Tanya what the error says; do not retry more than twice.
