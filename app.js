const TEST_FILES = [
  'tests/pia5.json',
  'tests/pia6.json',
  'tests/pia7.json',
  'tests/pia8.json',
  'tests/pia9.json',
];

const QUESTIONS_PER_TOPIC = 6;
const EXAM_SIZE = 30;
const STORAGE_KEYS = {
  usedIds: 'piaTest.usedQuestionIds',
  currentExam: 'piaTest.currentExam',
};

const state = {
  topics: [],
  usedIds: new Set(),
  currentExam: null,
};

const elements = {
  availableTotal: document.querySelector('#available-total'),
  newExamButton: document.querySelector('#new-exam-button'),
  resetButton: document.querySelector('#reset-button'),
  statusMessage: document.querySelector('#status-message'),
  topicsGrid: document.querySelector('#topics-grid'),
  examSection: document.querySelector('#exam-section'),
  questionsList: document.querySelector('#questions-list'),
  answeredCount: document.querySelector('#answered-count'),
  scoreCount: document.querySelector('#score-count'),
  mistakeCount: document.querySelector('#mistake-count'),
  progressBar: document.querySelector('#progress-bar'),
  resultsSection: document.querySelector('#results-section'),
  resultsSummary: document.querySelector('#results-summary'),
  errorsList: document.querySelector('#errors-list'),
  topicCardTemplate: document.querySelector('#topic-card-template'),
  questionTemplate: document.querySelector('#question-template'),
};

document.addEventListener('DOMContentLoaded', init);

async function init() {
  elements.newExamButton.addEventListener('click', startNewExam);
  elements.resetButton.addEventListener('click', resetPool);

  try {
    state.topics = await loadTopics();
    state.usedIds = new Set(readJson(STORAGE_KEYS.usedIds, []));
    state.currentExam = readJson(STORAGE_KEYS.currentExam, null);

    renderAvailability();

    if (state.currentExam) {
      renderExam();
      setStatus('Examen recuperado. Puedes continuar donde lo dejaste.');
    } else {
      setStatus(getPoolStatusMessage());
    }
  } catch (error) {
    elements.newExamButton.disabled = true;
    setStatus('No se pudieron cargar los tests. Abre la web desde un servidor local.');
  }
}

async function loadTopics() {
  const responses = await Promise.all(TEST_FILES.map((file) => fetch(file)));
  const topics = await Promise.all(responses.map((response) => {
    if (!response.ok) {
      throw new Error(`Error cargando ${response.url}`);
    }

    return response.json();
  }));

  return topics.map((topic, topicIndex) => {
    const file = TEST_FILES[topicIndex];
    const slug = file.split('/').pop().replace('.json', '');
    const preguntas = topic.preguntas.map((question, questionIndex) => ({
      ...question,
      id: question.id || `${slug}-${String(questionIndex + 1).padStart(3, '0')}`,
      topicTitle: topic.title,
      topicSlug: slug,
    }));

    return {
      title: topic.title,
      slug,
      preguntas,
    };
  });
}

function startNewExam() {
  if (!canCreateExam()) {
    setStatus('No quedan suficientes preguntas nuevas en cada tema. Resetea la bolsa para volver a usar todas.');
    return;
  }

  const questions = state.topics
    .flatMap((topic) => shuffle(getAvailableQuestions(topic)).slice(0, QUESTIONS_PER_TOPIC))
    .map((question) => ({
      id: question.id,
      topicTitle: question.topicTitle,
      pregunta: question.pregunta,
      respuestas: question.respuestas,
      correcta: question.correcta,
      selected: null,
    }));

  state.currentExam = {
    createdAt: new Date().toISOString(),
    questions: shuffle(questions),
  };

  for (const question of state.currentExam.questions) {
    state.usedIds.add(question.id);
  }

  persistState();
  renderAvailability();
  renderExam();
  setStatus('Examen generado. Las preguntas de este examen ya se han retirado de la bolsa.');
}

function resetPool() {
  state.usedIds = new Set();
  state.currentExam = null;
  localStorage.removeItem(STORAGE_KEYS.usedIds);
  localStorage.removeItem(STORAGE_KEYS.currentExam);
  elements.examSection.hidden = true;
  elements.resultsSection.hidden = true;
  elements.questionsList.innerHTML = '';
  renderAvailability();
  setStatus('Bolsa reseteada. Todas las preguntas vuelven a estar disponibles.');
}

function renderAvailability() {
  elements.topicsGrid.innerHTML = '';

  let totalAvailable = 0;
  for (const topic of state.topics) {
    const available = getAvailableQuestions(topic).length;
    totalAvailable += available;

    const card = elements.topicCardTemplate.content.firstElementChild.cloneNode(true);
    card.querySelector('h3').textContent = topic.title;
    card.querySelector('p').textContent = `${topic.preguntas.length} preguntas totales`;
    card.querySelector('.topic-card__count').textContent = `${available} libres`;
    elements.topicsGrid.append(card);
  }

  elements.availableTotal.textContent = totalAvailable;
  elements.newExamButton.disabled = !canCreateExam();
}

function renderExam() {
  elements.examSection.hidden = false;
  elements.questionsList.innerHTML = '';

  state.currentExam.questions.forEach((question, index) => {
    const card = elements.questionTemplate.content.firstElementChild.cloneNode(true);
    card.dataset.questionId = question.id;
    card.querySelector('.question-card__number').textContent = `Pregunta ${index + 1}`;
    card.querySelector('.question-card__topic').textContent = question.topicTitle;
    card.querySelector('h3').textContent = question.pregunta;

    const answersContainer = card.querySelector('.question-card__answers');
    for (const [key, text] of Object.entries(question.respuestas)) {
      const answerButton = document.createElement('button');
      answerButton.className = 'answer';
      answerButton.type = 'button';
      answerButton.dataset.answer = key;
      answerButton.innerHTML = `<span class="answer__key">${key}</span><span>${escapeHtml(text)}</span>`;
      answerButton.addEventListener('click', () => answerQuestion(question.id, key));
      answersContainer.append(answerButton);
    }

    elements.questionsList.append(card);
    renderQuestionState(question);
  });

  updateScoreboard();
}

function answerQuestion(questionId, selectedAnswer) {
  const question = state.currentExam.questions.find((item) => item.id === questionId);

  if (!question || question.selected) {
    return;
  }

  question.selected = selectedAnswer;
  persistState();
  renderQuestionState(question);
  updateScoreboard();
}

function renderQuestionState(question) {
  const card = elements.questionsList.querySelector(`[data-question-id="${question.id}"]`);
  const feedback = card.querySelector('.question-card__feedback');
  const answerButtons = card.querySelectorAll('.answer');

  answerButtons.forEach((button) => {
    const answer = button.dataset.answer;
    button.disabled = Boolean(question.selected);
    button.classList.toggle('answer--correct', Boolean(question.selected) && answer === question.correcta);
    button.classList.toggle('answer--wrong', Boolean(question.selected) && answer === question.selected && answer !== question.correcta);
  });

  feedback.classList.remove('is-correct', 'is-wrong');

  if (!question.selected) {
    feedback.textContent = '';
    return;
  }

  const correctText = question.respuestas[question.correcta];
  if (question.selected === question.correcta) {
    feedback.textContent = 'Correcta.';
    feedback.classList.add('is-correct');
    return;
  }

  feedback.textContent = `Incorrecta. La respuesta correcta es ${question.correcta.toUpperCase()}: ${correctText}`;
  feedback.classList.add('is-wrong');
}

function updateScoreboard() {
  const answered = state.currentExam.questions.filter((question) => question.selected).length;
  const score = state.currentExam.questions.filter((question) => question.selected === question.correcta).length;
  const mistakes = answered - score;

  elements.answeredCount.textContent = answered;
  elements.scoreCount.textContent = score;
  elements.mistakeCount.textContent = mistakes;
  elements.progressBar.style.width = `${(answered / EXAM_SIZE) * 100}%`;

  if (answered === EXAM_SIZE) {
    renderResults(score, mistakes);
    setStatus(`Examen terminado: ${score}/${EXAM_SIZE}.`);
  } else {
    elements.resultsSection.hidden = true;
  }
}

function renderResults(score, mistakes) {
  elements.resultsSection.hidden = false;
  elements.resultsSummary.textContent = `Has acertado ${score} de ${EXAM_SIZE} preguntas. Errores: ${mistakes}.`;
  elements.errorsList.innerHTML = '';

  const failedQuestions = state.currentExam.questions.filter((question) => question.selected !== question.correcta);

  if (!failedQuestions.length) {
    const empty = document.createElement('p');
    empty.textContent = 'No hay errores en este examen.';
    elements.errorsList.append(empty);
    return;
  }

  failedQuestions.forEach((question) => {
    const item = document.createElement('article');
    item.className = 'error-item';
    item.innerHTML = `
      <h3>${escapeHtml(question.pregunta)}</h3>
      <p><strong>Tema:</strong> ${escapeHtml(question.topicTitle)}</p>
      <p><strong>Tu respuesta:</strong> ${question.selected.toUpperCase()} - ${escapeHtml(question.respuestas[question.selected])}</p>
      <p><strong>Correcta:</strong> ${question.correcta.toUpperCase()} - ${escapeHtml(question.respuestas[question.correcta])}</p>
    `;
    elements.errorsList.append(item);
  });
}

function getAvailableQuestions(topic) {
  return topic.preguntas.filter((question) => !state.usedIds.has(question.id));
}

function canCreateExam() {
  return state.topics.length > 0 && state.topics.every((topic) => getAvailableQuestions(topic).length >= QUESTIONS_PER_TOPIC);
}

function getPoolStatusMessage() {
  if (canCreateExam()) {
    return 'Listo para generar un examen nuevo.';
  }

  return 'No quedan suficientes preguntas nuevas en cada tema. Resetea la bolsa para continuar.';
}

function persistState() {
  localStorage.setItem(STORAGE_KEYS.usedIds, JSON.stringify([...state.usedIds]));
  localStorage.setItem(STORAGE_KEYS.currentExam, JSON.stringify(state.currentExam));
}

function readJson(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function setStatus(message) {
  elements.statusMessage.textContent = message;
}

function shuffle(items) {
  const copy = [...items];

  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }

  return copy;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}
