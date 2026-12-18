-- The health card belongs to the animal, which can have several appeals over time.
ALTER TABLE appeals ADD COLUMN animal TEXT;
ALTER TABLE health ADD COLUMN animal TEXT;
UPDATE appeals SET animal = id WHERE type = 'rescuer';
UPDATE health SET animal = appeal;
CREATE INDEX health_by_animal ON health (animal, date);
