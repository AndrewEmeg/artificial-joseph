import express from 'express';
import Dream, { dreamIdFilter } from '../models/Dream.js';
import { getDreamInterpretation } from '../utils/ai-openai.js'; // or '../utils/ai-gemini.js' if using Gemini
import { validateText } from '../utils/validateText.js'

const router = express.Router();

// Get all dreams
router.get('/', async (req, res) => {
  try {
    const result = await Dream.find().sort({ created_at: -1 });
    res.json(result);
  } catch (error) {
    console.error('Error fetching dreams');
    res.status(500).json({ error: 'Failed to fetch dreams' });
  }
});

// Get single dream
router.get('/:id', async (req, res) => {
  try {
    const filter = dreamIdFilter(req.params.id);
    if (!filter) return res.status(404).json({ error: 'Dream not found' });
    const result = await Dream.findOne(filter);
    
    if (!result) {
      return res.status(404).json({ error: 'Dream not found' });
    }
    res.json(result);
  } catch (error) {
    console.error('Error fetching dream');
    res.status(500).json({ error: 'Failed to fetch dream' });
  }
});

// Create new dream with AI interpretation
router.post('/', async (req, res) => {

  const { dream_text } = req.body ?? {};

  // Validate input
  const validation = validateText(dream_text);
  if (!validation.valid) {
    return res.status(400).json({ error: validation.error, type: 'validation' });
  }

  try {
    let interpretation;
    try {
      interpretation = await getDreamInterpretation(validation.value);
    } catch (aiError) {
      console.error('AI interpretation failed:', aiError);
      return res.status(503).json({ 
        error: 'AI service temporarily unavailable.',
        type: 'ai_error'
      });
    }
    
    // Insert into database and return the created dream
    const dream = await Dream.create({ dream_text: validation.value, interpretation });
    
    res.status(201).json(dream);
  } catch (error) {
    console.error('Error creating dream');
    res.status(500).json({ error: 'Failed to save dream. Please try again.', type: 'database_error' });
  }
});

// Delete dream
router.delete('/:id', async (req, res) => {
  try {
    const filter = dreamIdFilter(req.params.id);
    if (!filter) return res.status(404).json({ error: 'Dream not found' });
    const result = await Dream.deleteOne(filter);
    
    if (result.deletedCount === 0) {
      return res.status(404).json({ error: 'Dream not found' });
    }
    
    res.json({ message: 'Dream deleted successfully' });
  } catch (error) {
    console.error('Error deleting dream');
    res.status(500).json({ error: 'Failed to delete dream' });
  }
});

export default router;
