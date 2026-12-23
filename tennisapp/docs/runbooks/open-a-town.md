# Open a town

A town is a line in `towns.json`: its name, its timezone, and its public courts.

1. Add it. Each `id` is permanent, so make it plain. Find a court on a map and copy its latitude and longitude.

   ```json
   [
     {
       "id": "maplewood", "name": "Maplewood", "timezone": "America/New_York",
       "courts": [
         { "id": "maplewood-park", "name": "Memorial Park", "lat": 40.7312, "lon": -74.2735, "lights": true, "meetAt": "the clubhouse" }
       ]
     }
   ]
   ```

   Optional for a court: `surface` (`hard`, `clay`, `grass`, `carpet`) and `limitMinutes`.
2. Run `npm run towns`. It says which towns are open, or what is wrong and changes nothing.
3. New Offers wait for your approval until you turn that off for the town in the Operator's settings.

Run it again after any edit. A court you take out of the file closes: matches already there keep it,
and nobody is sent there again. Corrections made on the Operator's pages are overwritten by the file,
so copy them here.

**Someone else should run the town:** they sign in to Rally once, then `npm run operator`.
