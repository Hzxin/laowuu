const config = require('./config');

function catLine(english, chinese) {
  const language = config.get('catDialogueLanguage') || Intl.DateTimeFormat().resolvedOptions().locale;
  return language.startsWith('zh') ? chinese : english;
}

module.exports = { catLine };
