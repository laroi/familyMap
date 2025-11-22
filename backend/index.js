// index.js
const app = require('./routes');

const PORT = process.env.PORT || 3005;

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}/graphql`);
});
